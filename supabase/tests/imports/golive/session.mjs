// One psql session in the local database container, kept open, so that everything a rehearsal writes is in one
// transaction that is rolled back. Only the local Docker engine: this can never reach staging or production.
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const root = new URL("../../../../", import.meta.url);

function container() {
  if (process.env.DOCKER_HOST || (process.env.DOCKER_CONTEXT && process.env.DOCKER_CONTEXT !== "default")) {
    throw new Error("refusing to run: only the local Docker engine (unset DOCKER_HOST and DOCKER_CONTEXT)");
  }
  if (process.env.GOLIVE_DB_CONTAINER) return process.env.GOLIVE_DB_CONTAINER;
  const config = readFileSync(new URL("supabase/config.jsonc", root), "utf8");
  return `supabase_db_${/"project_id":\s*"([^"]+)"/.exec(config)[1]}`;
}

export function open() {
  const args = ["--context", "default", "exec", "-i", container()];
  args.push("psql", "-h", "127.0.0.1", "-U", "supabase_admin", "-d", "postgres", "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1");
  // Windows: docker is a shell script there on some machines (GOLIVE_DOCKER names it).
  const by = process.env.GOLIVE_DOCKER;
  const psql = by && existsSync(by) ? spawn("bash", [by, ...args], { env: { ...process.env, MSYS_NO_PATHCONV: "1" } }) : spawn("docker", args);
  let out = "";
  let err = "";
  let waiting = null;
  let ended = null;
  let n = 0;
  psql.stdout.setEncoding("utf8").on("data", (d) => {
    out += d;
    if (waiting && out.includes(waiting.mark)) {
      const { mark, resolve } = waiting;
      const text = out.slice(0, out.indexOf(mark)).trim();
      out = "";
      waiting = null;
      resolve(text);
    }
  });
  psql.stderr.setEncoding("utf8").on("data", (d) => (err += d));
  psql.stdin.on("error", () => {});
  psql.on("close", (code) => {
    ended = new Error(`psql ended (${code}): ${err.slice(-1500)}\n--- while running: ${waiting?.sql.slice(0, 600)}`);
    waiting?.reject(ended);
  });
  const sql = (text) =>
    new Promise((resolve, reject) => {
      if (ended) return reject(ended);
      const mark = `--mark-${++n}--`;
      err = "";
      waiting = { mark, resolve, reject, sql: text };
      psql.stdin.write(`${text.trim().replace(/;$/, "")};\n\\echo ${mark}\n`);
    });
  return {
    sql,
    /** As the superuser of the local image, for what no code of the panel may do; the rest runs as postgres. */
    admin: async (text) => {
      const r = await sql(`reset session authorization; set local session_replication_role = replica; ${text}`);
      await sql("set local session_replication_role = origin; set session authorization postgres");
      return r;
    },
    json: async (text) => JSON.parse((await sql(text)) || "null"),
    end: () => new Promise((resolve) => (ended ? resolve() : (psql.on("close", resolve), psql.stdin.end("rollback;\n")))),
  };
}

/** A text as an SQL string, whatever it holds. */
export const lit = (v) => (v === null || v === undefined ? "null" : `E'${String(v).replaceAll("\\", "\\\\").replaceAll("'", "''").replaceAll("\n", "\\n").replaceAll("\r", "\\r")}'`);
