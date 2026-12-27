#!/usr/bin/env node
// Is this database dump whole and readable? (P5-T03, .github/workflows/backup.yml)
//
//   node scripts/backup-check.mjs schemas            the schemas whose rows are dumped, for the dump command
//   node scripts/backup-check.mjs check <dir>        reads <dir>/{roles,schema,data}.sql from start to end and
//                                                    writes <dir>/manifest.json; exit 1 on any problem
//
// Environment for check: BACKUP_TARGET (production or staging), BACKUP_COMMIT, BACKUP_LAST_MIGRATION.
//
// It fails when a file is empty or cut off, a row does not have as many values as its table has columns, an
// important table is missing, or a table exists whose schema is neither in DATA_SCHEMAS nor in NOT_COPIED (a
// later migration made a new schema and nobody decided about it here). The output and the manifest hold table names and numbers of rows,
// never a value from a row. The restore drill (docs/runbook.md) compares the restored database with the
// manifest. No dependencies.

import { createHash } from "node:crypto";
import { createReadStream, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

/** Every schema of our own that holds tables. Supabase's own (auth, storage, vault, cron, ...) are left out
 *  on purpose: see docs/runbook.md, "What the nightly copy holds". */
export const DATA_SCHEMAS = ["public", "private", "kpi", "deliverables"];
/** Schemas of our own whose rows are never copied, each with its reason. The empty table is in schema.sql. */
export const NOT_COPIED = {
  kiganto_environment: "a copy of production must not call a drill production",
};
const schemaOf = (table) => table.split(".")[0];
const isLeftOut = (table) => Object.hasOwn(NOT_COPIED, schemaOf(table));
/** Tables that must be in every dump, and those that are never empty once the first deploy is done. */
export const MUST_EXIST = [
  "public.people",
  "public.brands",
  "public.tasks",
  "public.threads",
  "public.audit_log",
  "public.invoices",
  "public.settings",
  "public.business_units",
];
export const NEVER_EMPTY = [
  "public.settings",
  "public.business_units",
  "public.role_profiles",
];

const COPY = /^COPY "([^"]+)"\."([^"]+)" \((.*)\) FROM stdin;$/;
const TABLE =
  /^CREATE (?:UNLOGGED )?TABLE (?:IF NOT EXISTS )?"([^"]+)"\."([^"]+)"/;

/** Reads the lines of data.sql: rows per table, and every problem found. */
export async function readData(lines) {
  const tables = {};
  const problems = [];
  let open = null;
  let ended = false;
  for await (const line of lines) {
    if (open) {
      if (line === "\\.") {
        open = null;
        continue;
      }
      tables[open.name] += 1;
      if (line.split("\t").length !== open.columns && !open.bad) {
        open.bad = true;
        problems.push(
          `${open.name}: row ${tables[open.name]} does not have ${open.columns} values`,
        );
      }
      continue;
    }
    const m = COPY.exec(line);
    if (m) {
      open = {
        name: `${m[1]}.${m[2]}`,
        columns: m[3].split('", "').length,
        bad: false,
      };
      tables[open.name] = 0;
    } else if (line === "RESET ALL;") ended = true;
  }
  if (open) problems.push(`the file stops in the middle of ${open.name}`);
  else if (!ended) problems.push("data.sql has no end mark (cut off?)");
  return { tables, problems };
}

/** Names of the tables that schema.sql creates. */
export async function readSchema(lines) {
  const names = [];
  for await (const line of lines) {
    const m = TABLE.exec(line);
    if (m) names.push(`${m[1]}.${m[2]}`);
  }
  return names;
}

export function compare(schemaTables, { tables, problems }) {
  const out = [...problems];
  const outside = schemaTables.filter(
    (t) => !DATA_SCHEMAS.includes(schemaOf(t)) && !isLeftOut(t),
  );
  if (outside.length > 0)
    out.push(
      `tables outside the dumped schemas: ${outside.join(", ")} (add the schema to DATA_SCHEMAS, or with a reason to NOT_COPIED, in scripts/backup-check.mjs)`,
    );
  const missing = schemaTables.filter(
    (t) => !outside.includes(t) && !isLeftOut(t) && !(t in tables),
  );
  const copied = Object.keys(tables).filter(isLeftOut);
  if (copied.length > 0)
    out.push(
      `${copied.join(", ")} must never be copied: ${NOT_COPIED[schemaOf(copied[0])]}`,
    );
  if (missing.length > 0)
    out.push(`no rows section for: ${missing.join(", ")}`);
  if (schemaTables.length === 0) out.push("schema.sql creates no table");
  for (const t of MUST_EXIST)
    if (!(t in tables)) out.push(`${t} is not in the dump`);
  for (const t of NEVER_EMPTY) if (tables[t] === 0) out.push(`${t} is empty`);
  return [...new Set(out)];
}

const linesOf = (path) =>
  createInterface({
    input: createReadStream(path, "utf8"),
    crlfDelay: Infinity,
  });

async function sha256(path) {
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of createReadStream(path)) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  return { sha256: hash.digest("hex"), bytes };
}

export async function checkDump(
  dir,
  { target = "", commit = "", lastMigration = "", now = new Date() } = {},
) {
  const files = {};
  for (const name of ["roles.sql", "schema.sql", "data.sql"]) {
    try {
      files[name] = await sha256(join(dir, name));
    } catch {
      return { ok: false, problems: [`${name} could not be read`] };
    }
    if (files[name].bytes === 0)
      return { ok: false, problems: [`${name} is empty`] };
  }
  const schemaTables = await readSchema(linesOf(join(dir, "schema.sql")));
  const data = await readData(linesOf(join(dir, "data.sql")));
  const problems = compare(schemaTables, data);
  if (!["production", "staging"].includes(target))
    problems.push("BACKUP_TARGET must be production or staging");
  if (!/^\d{14}$/.test(lastMigration))
    problems.push(
      "BACKUP_LAST_MIGRATION must be the 14 digits of the newest migration",
    );
  const rows = Object.values(data.tables).reduce((a, b) => a + b, 0);
  const manifest = {
    target,
    made_at: now.toISOString(),
    commit,
    last_migration: lastMigration,
    files,
    total_rows: rows,
    tables: data.tables,
  };
  return {
    ok: problems.length === 0,
    problems,
    manifest,
    leftOut: schemaTables.filter(isLeftOut),
  };
}

const isMain =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const [mode, dir] = process.argv.slice(2);
  if (mode === "schemas") {
    console.log(DATA_SCHEMAS.join(","));
    process.exit(0);
  }
  if (mode !== "check" || !dir) {
    console.error("usage: node scripts/backup-check.mjs schemas | check <dir>");
    process.exit(2);
  }
  const r = await checkDump(dir, {
    target: process.env.BACKUP_TARGET,
    commit: process.env.BACKUP_COMMIT,
    lastMigration: process.env.BACKUP_LAST_MIGRATION,
  });
  if (r.manifest && r.ok) {
    writeFileSync(
      join(dir, "manifest.json"),
      `${JSON.stringify(r.manifest, null, 2)}\n`,
    );
    console.log(
      `ok   the dump reads from start to end: ${Object.keys(r.manifest.tables).length} tables, ${r.manifest.total_rows} rows, newest migration ${r.manifest.last_migration}`,
    );
  }
  for (const t of r.leftOut ?? [])
    console.log(`ok   ${t} is left out on purpose: ${NOT_COPIED[schemaOf(t)]}`);
  for (const p of r.problems) console.log(`FAIL ${p}`);
  console.log(`backup-check: ${r.ok ? "PASS" : "FAIL"}`);
  process.exit(r.ok ? 0 : 1);
}
