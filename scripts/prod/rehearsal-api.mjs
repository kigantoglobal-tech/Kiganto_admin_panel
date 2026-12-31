// Stands in for Supabase's Management API in rehearse-connect.sh: questions go to the empty local database with the
// fixed name below, settings live in a file. It opens no connection and cannot reach any other database.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const CONTAINER = "supabase_db_kiganto-rehearse";
const reply = (status, body) => new Response(JSON.stringify(body), { status });

function ask({ query, read_only: readOnly, parameters = [] }) {
  const sql = parameters.reduce(
    (q, p, i) => q.replaceAll(`$${i + 1}`, `'${String(p).replaceAll("'", "''")}'`),
    query,
  );
  const psql = ["exec", "-i", CONTAINER, "psql", "-U", "postgres", "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"];
  const [cmd, args] =
    process.platform === "win32" ? ["wsl.exe", ["-d", "Ubuntu-24.04", "-e", "docker", ...psql]] : ["docker", psql];
  try {
    const out = execFileSync(cmd, args, {
      input: `begin${readOnly ? " read only" : ""};\nselect coalesce(json_agg(q), '[]') from (${sql}) q;\ncommit;\n`,
      stdio: ["pipe", "pipe", "pipe"],
    });
    return reply(200, JSON.parse(out.toString()));
  } catch (error) {
    return reply(400, { message: String(error.stderr ?? error.message).trim().slice(0, 300) });
  }
}

export function rehearsalFetch(dir) {
  const file = join(dir, "settings.json");
  return async (url, init) => {
    const path = new URL(url).pathname.replace(/^\/v1\/projects\/[^/]+/, "");
    const body = init.body ? JSON.parse(init.body) : undefined;
    if (path === "/database/query") return ask(body);
    const settings = JSON.parse(readFileSync(file, "utf8"));
    if (!(path in settings)) return reply(404, { message: `no ${path} in the rehearsal` });
    if (init.method === "PATCH") {
      Object.assign(settings[path], body);
      writeFileSync(file, JSON.stringify(settings, null, 1));
    }
    return reply(200, settings[path]);
  };
}
