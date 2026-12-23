import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { MeUnavailableError } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { checkSameOrigin } from "@/lib/supabase/same-origin";
import {
  type ErrorCode,
  type ImportOutcome,
  MAX_BODY_BYTES,
  MAX_CSV_CHARS,
  sheetNameSchema,
} from "./contract";
import { applyImport, logOutcome, validateImport } from "./import-api";

/**
 * The two POST route handlers of /admin/imports (validate/route.ts and
 * apply/route.ts). They are route handlers, not Server Actions, because a CSV
 * may be up to 2,000,000 characters and Server Actions take 1 MB by default
 * (next.config.ts is not this task's file).
 *
 * Every request:
 * 1. must come from a page of this app (checkSameOrigin, as sign-out does);
 * 2. runs requireMe() first: no session or no person answers 401
 *    "signed_out" as JSON (a redirect would be followed by fetch);
 * 3. is read with the function's own limits, then passed on as the person.
 *
 * The answer is always JSON (an ImportOutcome) with Cache-Control: no-store.
 */

const HTTP_STATUS: Readonly<Record<ErrorCode, number>> = {
  bad_request: 400,
  unknown_sheet: 400,
  unauthorized: 401,
  signed_out: 401,
  sheet_not_allowed: 403,
  not_uploader: 403,
  forbidden_origin: 403,
  import_not_found: 404,
  not_found: 502,
  method_not_allowed: 502,
  import_not_ready: 409,
  file_changed: 409,
  import_busy: 409,
  apply_not_finished: 502,
  file_too_large: 413,
  rate_limited: 429,
  outcome_unknown: 502,
  unreachable: 502,
  bad_response: 502,
  internal: 502,
  timeout: 504,
  try_again: 503,
};

function respond(outcome: ImportOutcome): NextResponse {
  const status = outcome.ok ? 200 : HTTP_STATUS[outcome.error];
  const headers = new Headers({ "Cache-Control": "no-store" });
  if (!outcome.ok && outcome.retryAfterSeconds !== undefined) {
    headers.set("Retry-After", String(Math.ceil(outcome.retryAfterSeconds)));
  }
  return NextResponse.json(outcome, { status, headers });
}

function fail(error: ErrorCode): NextResponse {
  return respond({ ok: false, error });
}

function isRedirect(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    String((error as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")
  );
}

/** Same origin, then the person. Returns a response to send, or null to go on. */
async function guard(request: NextRequest): Promise<NextResponse | null> {
  const check = checkSameOrigin(request);
  if (!check.allowed) {
    console.warn(`[imports] request refused (${check.reason}).`);
    return fail("forbidden_origin");
  }
  try {
    await requireMe();
  } catch (error) {
    if (isRedirect(error)) return fail("signed_out");
    if (error instanceof MeUnavailableError) return fail("try_again");
    throw error;
  }
  return null;
}

/** The JSON body, within the function's 4 MiB, or the error to answer. */
/**
 * Reads the body as a stream and stops as soon as more than MAX_BODY_BYTES
 * have arrived, also when no Content-Length was sent (chunked bodies).
 */
async function readCapped(
  request: NextRequest,
): Promise<{ text: string } | { error: ErrorCode }> {
  if (!request.body) return { text: "" };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel().catch(() => undefined);
        return { error: "file_too_large" };
      }
      chunks.push(value);
    }
  } catch {
    return { error: "bad_request" };
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } catch {
    return { error: "bad_request" };
  }
}

async function readJson(
  request: NextRequest,
): Promise<{ body: unknown } | { error: ErrorCode }> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return { error: "file_too_large" };
  }
  const read = await readCapped(request);
  if ("error" in read) return read;
  const text = read.text;
  try {
    return { body: JSON.parse(text) as unknown };
  } catch {
    return { error: "bad_request" };
  }
}

const csvSchema = z.string();

export const validateRequestSchema = z.object({
  sheet: sheetNameSchema,
  file_name: z.string().min(1).max(255),
  csv: csvSchema,
});

export const applyRequestSchema = z.object({
  import_id: z.guid(),
  csv: csvSchema,
});

export async function handleValidate(
  request: NextRequest,
): Promise<NextResponse> {
  const refused = await guard(request);
  if (refused) return refused;
  const read = await readJson(request);
  if ("error" in read) return fail(read.error);
  const parsed = validateRequestSchema.safeParse(read.body);
  if (!parsed.success) {
    const sheetOnly = validateRequestSchema
      .pick({ file_name: true, csv: true })
      .safeParse(read.body);
    return fail(sheetOnly.success ? "unknown_sheet" : "bad_request");
  }
  if (parsed.data.csv.length > MAX_CSV_CHARS) return fail("file_too_large");
  const outcome = await validateImport(parsed.data);
  logOutcome("validate", outcome);
  return respond(outcome);
}

export async function handleApply(request: NextRequest): Promise<NextResponse> {
  const refused = await guard(request);
  if (refused) return refused;
  const read = await readJson(request);
  if ("error" in read) return fail(read.error);
  const parsed = applyRequestSchema.safeParse(read.body);
  if (!parsed.success) return fail("bad_request");
  if (parsed.data.csv.length > MAX_CSV_CHARS) return fail("file_too_large");
  const outcome = await applyImport(parsed.data);
  logOutcome("apply", outcome);
  return respond(outcome);
}
