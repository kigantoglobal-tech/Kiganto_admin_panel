import { onHostedDeploy } from "@/lib/hosting";
import { requireSupabaseEnv, SupabaseConfigError } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import type { ImportOutcome, Template } from "./contract";
import { outcomeFromAnswer, templatesFromAnswer } from "./outcome";

/**
 * Calls the `import` edge function from the server (route handlers and the
 * page), as the signed-in person (P1-T18 contract):
 *
 * - `Authorization: Bearer <the person's own access token>` and
 *   `apikey: <publishable key>`. Never the service role key (G-05): web/ has
 *   none, and the function writes target rows with the caller's rights only.
 * - The function sends no CORS headers; the browser never calls it.
 * - Callers run requireMe() first; this module does not check the person.
 *
 * Where it is: `${NEXT_PUBLIC_SUPABASE_URL}/functions/v1/import`. For local
 * e2e runs only, KIGANTO_IMPORT_FUNCTION_URL may point at a function served
 * on this machine (for example an edge runtime of another worktree); any
 * value that is not plain http on 127.0.0.1 or localhost is refused, and on
 * any hosted deploy the setting is ignored: Vercel (any VERCEL_ENV), Netlify
 * (any deploy context, build or run time), or both signals at once
 * (onHostedDeploy in lib/hosting.ts; P1-T18 frontend security I-5, P1-T27).
 */

/** Waits for the session check and the templates. */
const SHORT_TIMEOUT_MS = 15_000;
/** The function waits 75 s for the database; this waits a little longer. */
const LONG_TIMEOUT_MS = 90_000;

export function importFunctionUrl(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  // Never on a hosted deploy (any host, any context): there the override is
  // ignored and the function is always the project's own. Local runs only.
  const override = onHostedDeploy(env)
    ? ""
    : (env.KIGANTO_IMPORT_FUNCTION_URL?.trim() ?? "");
  if (override !== "") {
    if (!isLocalHttpUrl(override)) {
      throw new SupabaseConfigError(
        "KIGANTO_IMPORT_FUNCTION_URL is for local test runs only: an http URL on 127.0.0.1 or localhost.",
      );
    }
    return override.replace(/\/+$/, "");
  }
  const { url } = requireSupabaseEnv();
  return `${url.replace(/\/+$/, "")}/functions/v1/import`;
}

function isLocalHttpUrl(value: string): boolean {
  if (/[?#@,%\\\s]/.test(value) || !value.startsWith("http://")) return false;
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === "http:" &&
      parsed.username === "" &&
      parsed.password === "" &&
      (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
    );
  } catch {
    return false;
  }
}

type Answer =
  | { kind: "answer"; status: number; body: unknown }
  | { kind: "unreachable" }
  | { kind: "timeout" }
  | { kind: "signed_out" };

async function call(
  route: "templates" | "validate" | "apply",
  body: unknown,
  timeoutMs: number,
): Promise<Answer> {
  const supabase = await createClient();
  // requireMe() has already asked the database who this is; the token here
  // is only passed on, and the function checks it again (verify_jwt, then
  // current_person_id()).
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) return { kind: "signed_out" };

  const { publishableKey } = requireSupabaseEnv();
  let response: Response;
  try {
    response = await fetch(`${importFunctionUrl()}/${route}`, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: publishableKey,
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      // A redirect is never followed: the token goes to this URL only.
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    return name === "TimeoutError" || name === "AbortError"
      ? { kind: "timeout" }
      : { kind: "unreachable" };
  }
  let parsed: unknown = null;
  try {
    parsed = await response.json();
  } catch {
    parsed = null;
  }
  return { kind: "answer", status: response.status, body: parsed };
}

function toOutcome(answer: Answer): ImportOutcome {
  switch (answer.kind) {
    case "answer":
      return outcomeFromAnswer(answer.status, answer.body);
    case "signed_out":
      return { ok: false, error: "signed_out" };
    case "timeout":
      return { ok: false, error: "timeout" };
    case "unreachable":
      return { ok: false, error: "unreachable" };
  }
}

export async function validateImport(input: {
  sheet: string;
  file_name: string;
  csv: string;
}): Promise<ImportOutcome> {
  return toOutcome(await call("validate", input, LONG_TIMEOUT_MS));
}

export async function applyImport(input: {
  import_id: string;
  csv: string;
}): Promise<ImportOutcome> {
  return toOutcome(await call("apply", input, LONG_TIMEOUT_MS));
}

/** The templates, or null when the function could not answer (the page shows its error state). */
export async function loadTemplates(): Promise<Template[] | null> {
  const answer = await call("templates", undefined, SHORT_TIMEOUT_MS);
  if (answer.kind !== "answer") return null;
  return templatesFromAnswer(answer.status, answer.body);
}

/** Log line for a failed call: the code only, never a token, a cell or a message (G-06). */
export function logOutcome(step: string, outcome: ImportOutcome): void {
  if (outcome.ok) return;
  console.warn(`[imports] ${step}: ${outcome.error}`);
}
