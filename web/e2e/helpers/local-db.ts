import { execFileSync } from "node:child_process";

// The local database helpers of the e2e tests, shared by f1-sign-in.spec.ts
// and shell.spec.ts (moved from f1-sign-in.spec.ts in P1-T08, unchanged),
// and the matching guard for the Supabase URL (P1-T08 security L-3).
//
//   NEXT_PUBLIC_SUPABASE_URL  local Supabase only: the specs that sign up test
//                     accounts call requireLocalSupabaseUrl before any test
//                     runs, so a remote URL fails the run (isLocalSupabaseUrl).
//   E2E_DATABASE_URL  local database only (from `supabase status`). Refused
//                     unless it is a plain URL on 127.0.0.1 or localhost with
//                     no query string, and none of PGHOST, PGHOSTADDR or
//                     PGSERVICE is set (isLocalDatabase below).
//   E2E_PSQL          optional: the psql command as a JSON array, for machines
//                     without a psql client, e.g. ["docker","exec","-i","<db
//                     container>","psql"] (the URL is then as seen from inside
//                     the container). Default: ["psql"].
// local-db.spec.ts tests the guard.

export type Env = Readonly<Record<string, string | undefined>>;

/**
 * True only for a plain URL of a database on this machine: scheme postgres
 * or postgresql, host 127.0.0.1 or localhost, no query string and no
 * fragment (libpq reads host, hostaddr and service from the query, which
 * could point anywhere), and none of PGHOST, PGHOSTADDR or PGSERVICE set
 * (psql would use them too). A guard against mistakes: the value comes from
 * CI or a developer.
 */
export function isLocalDatabase(url: string, env: Env = process.env): boolean {
  if (
    env.PGHOST !== undefined ||
    env.PGHOSTADDR !== undefined ||
    env.PGSERVICE !== undefined
  ) {
    return false;
  }
  if (url.includes("?") || url.includes("#")) return false;
  // libpq splits user info at the first "@" and accepts comma host lists and
  // percent-encoding, while URL splits at the last "@"; refuse anything where
  // the two could read different hosts (P1-T06 security round 2, R2-L1).
  if (url.includes(",") || url.includes("%")) return false;
  if (url.indexOf("@") !== url.lastIndexOf("@")) return false;
  if (!url.startsWith("postgresql://") && !url.startsWith("postgres://")) {
    return false;
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "postgresql:" && parsed.protocol !== "postgres:") {
    return false;
  }
  if (parsed.search !== "" || parsed.hash !== "") return false;
  return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
}

/**
 * True only for a plain URL of Supabase on this machine, as strict as
 * isLocalDatabase: scheme http, host 127.0.0.1 or localhost (any port), no
 * user info, path, query string or fragment, and none of the characters that
 * parsers read differently ("@", ",", "%", a backslash, whitespace). The
 * e2e tests sign up test accounts there, so it must never be staging or
 * production.
 */
export function isLocalSupabaseUrl(url: string): boolean {
  if (/[?#@,%\\\s]/.test(url)) return false;
  if (!url.startsWith("http://")) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:") return false;
  if (parsed.username !== "" || parsed.password !== "") return false;
  if (parsed.search !== "" || parsed.hash !== "") return false;
  if (parsed.pathname !== "/") return false;
  return parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost";
}

/**
 * For the top of a spec: an unset URL is fine (its tests skip), a set one
 * must be local, or the spec fails before any of its tests runs.
 */
export function requireLocalSupabaseUrl(url: string): void {
  if (url !== "" && !isLocalSupabaseUrl(url)) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL must be the local Supabase (http://127.0.0.1 or http://localhost, any port, nothing else) for the e2e tests.",
    );
  }
}

export function psqlCommand(): string[] {
  const raw = process.env.E2E_PSQL;
  if (!raw) return ["psql"];
  const parsed: unknown = JSON.parse(raw);
  if (
    !Array.isArray(parsed) ||
    parsed.length === 0 ||
    !parsed.every((part) => typeof part === "string")
  ) {
    throw new Error("E2E_PSQL must be a JSON array of strings.");
  }
  return parsed as string[];
}

/** Runs SQL on the LOCAL database as its owner. Values go in as psql variables, never spliced. */
export function localSql(
  sql: string,
  vars: Record<string, string> = {},
): string {
  const DATABASE_URL = process.env.E2E_DATABASE_URL ?? "";
  if (!isLocalDatabase(DATABASE_URL)) {
    throw new Error(
      "E2E_DATABASE_URL must be a plain local database URL, with no PGHOST, PGHOSTADDR or PGSERVICE set.",
    );
  }
  const args = [DATABASE_URL, "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"];
  for (const [name, value] of Object.entries(vars))
    args.push("-v", `${name}=${value}`);
  const [command = "psql", ...prefix] = psqlCommand();
  return execFileSync(command, [...prefix, ...args], {
    input: sql,
    encoding: "utf8",
  }).trim();
}
