// node --test scripts/ : supabase/seed.sql must start with the production guard (P1-T23, P1-T01 security
// M1). The guard's behaviour is pinned by supabase/tests/auth/staging_guards.test.sql; this pins its place.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

/** The SQL statements of a file with line comments and blank lines removed (enough for seed.sql). */
export function statements(sql) {
  const code = sql
    .split(/\r?\n/)
    .map((line) => line.replace(/--.*$/, "").trim())
    .filter((line) => line.length > 0)
    .join("\n");
  return code.split(";").map((s) => s.trim()).filter((s) => s.length > 0);
}

test("seed.sql's first statement is the production guard", () => {
  const first = statements(read("supabase/seed.sql"))[0];
  assert.equal(first, "select private.refuse_on_production('supabase/seed.sql')");
});

test("the guard function is created by a migration", () => {
  const dir = new URL("supabase/migrations/", root);
  const defining = readdirSync(dir).filter((f) =>
    /create or replace function private\.refuse_on_production\(p_what text\)/.test(readFileSync(new URL(f, dir), "utf8")),
  );
  assert.deepEqual(defining, ["20261224600000_23_staging_guards.sql"]);
});

test("statements() ignores comments, so a guard that is commented out does not count", () => {
  const sql = "-- header\n-- select private.refuse_on_production('x');\ninsert into t values (1);\n";
  assert.equal(statements(sql)[0], "insert into t values (1)");
});
