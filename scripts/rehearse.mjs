#!/usr/bin/env node
// The part of rehearse-install.sh that reads files and judges answers. It asks no database itself.
//
//   node scripts/rehearse.mjs mark staging|production   the SQL a person copies from the guide, exactly as it stands there
//   node scripts/rehearse.mjs sql                       one query that runs what the deploy asks (preflight, facts, Vault)
//   node scripts/rehearse.mjs facts <environment|none>  judges the answer to that query (stdin)
//   node scripts/rehearse.mjs jobs                      judges the background jobs and their one run (JSON on stdin)
//   node scripts/rehearse.mjs compare <manifest.json>   the SQL that names every table whose number of rows differs
//
// Every judging mode prints one line per check, "ok" or "FAIL", and exits 1 on any FAIL.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import {
  doc,
  documented,
  migrations,
  missing,
  scheduled,
} from "./scheduled-jobs.mjs";
import {
  DB_QUERY,
  PREFLIGHT_QUERY,
  VAULT_QUERY,
  firstRow,
} from "./staging-settings.mjs";

const GUIDES = {
  staging: "docs/11-staging-setup.md",
  production: "docs/12-production-setup.md",
};

/** The one SQL block of the guide that writes the mark. */
export function markFrom(guide, environment) {
  const blocks = [...guide.matchAll(/^ *```sql\r?\n([\s\S]*?)^ *```/gm)]
    .map((m) => m[1])
    .filter((sql) => sql.includes("insert into kiganto_environment.mark"));
  if (blocks.length !== 1 || !blocks[0].includes(`values ('${environment}')`))
    throw new Error(
      `the guide for ${environment} must hold exactly one block that writes the mark '${environment}'`,
    );
  return blocks[0];
}

/**
 * Everything the deploy asks a database; the project reference is made up. The last line is the preflight on a
 * database without the table, as before the very first deploy. Nothing of this stays: it is rolled back.
 */
export const QUESTIONS = `begin;
prepare vault_facts(text) as ${VAULT_QUERY};
${PREFLIGHT_QUERY};
${DB_QUERY};
execute vault_facts('abcdefghijklmnopqrst');
drop schema kiganto_environment cascade;
${PREFLIGHT_QUERY};
rollback;`;

/** Judges the four lines that QUESTIONS prints, for a database that is staging, production or marked as nothing. */
export function judgeFacts(output, environment) {
  const lines = [];
  const [preflight, facts = "{}", vault = "{}", empty] = output
    .split(/\r?\n/)
    .filter((l, i, all) => i < all.length - 1 || l !== "");
  const marked = environment === "none" ? "" : environment;
  const db = firstRow([{ r: facts }]);
  const rule = (good, words) =>
    lines.push(`${good ? "ok  " : "FAIL"} ${words}`);
  rule(
    preflight === marked && db.app_environment === marked,
    `the deploy reads the mark as ${JSON.stringify(preflight)}, want ${JSON.stringify(marked)}`,
  );
  if (environment !== "none") {
    rule(
      db.owner_reads_auth === true && db.hooks_callable === true,
      "the access check reads bans and sessions, and Auth may call the sign-in hooks",
    );
    rule(db.reference_loaded === true, "the reference data is there");
    rule(
      db.test_domain_allowed === (environment === "staging"),
      `the made-up sign-in domain is ${db.test_domain_allowed ? "allowed" : "not allowed"}`,
    );
  }
  rule("vault_cron_secret_long" in JSON.parse(vault), "Vault can be read");
  rule(
    empty === "",
    "on a database without the table the preflight answers and does not break",
  );
  return { ok: lines.every((l) => l.startsWith("ok")), lines };
}

/**
 * Judges { jobs: [{name, active}], ran: [{name, result, ms}], kpi: [failures of one run, ...], warnings: "..." }.
 * The jobs must be exactly those the migrations schedule; scheduled-jobs.test.mjs holds these against docs/02.
 */
export function judgeJobs({ jobs, ran, kpi, warnings = "" }, expected, rows) {
  const lines = [];
  const fail = (words) => lines.push(`FAIL ${words}`);
  const there = new Set((jobs ?? []).map((j) => j.name));
  const wanted = new Set(expected.map((j) => j.name));
  for (const name of wanted)
    if (!there.has(name)) fail(`the job ${name} is missing`);
  for (const named of missing(
    rows,
    expected.filter((j) => there.has(j.name)),
  ))
    fail(`nothing starts ${named}, which docs/02 names`);
  for (const name of there)
    if (!wanted.has(name))
      fail(`the job ${name} is scheduled by no migration we know`);
  for (const j of jobs ?? []) if (!j.active) fail(`the job ${j.name} is off`);
  const done = new Map((ran ?? []).map((r) => [r.name, r]));
  for (const name of there)
    if (!done.has(name)) fail(`the job ${name} was not run`);
  for (const r of done.values())
    if (r.result !== "ok") fail(`the job ${r.name}: ${r.result}`);
  for (const f of (kpi ?? []).flat())
    fail(`a KPI could not be worked out: ${JSON.stringify(f)}`);
  for (const line of new Set(
    warnings.split(/\r?\n/).filter((l) => /WARNING: +kpi\./.test(l)),
  ))
    fail(line.trim());
  if (lines.length === 0) {
    const slowest = [...done.values()].sort((a, b) => b.ms - a.ms)[0];
    lines.push(
      `ok   ${there.size} background jobs, each ran once without an error (the slowest: ${slowest?.name}, ${slowest?.ms} ms)`,
    );
  }
  return { ok: lines.every((l) => l.startsWith("ok")), lines };
}

/** One line for each table whose number of rows is not the one in the manifest. */
export const compareSql = (tables) =>
  `${Object.entries(tables)
    .map(([t, n]) => {
      if (!/^[a-z_]+\.[a-z0-9_]+$/.test(t) || !Number.isInteger(n))
        throw new Error(`not a table and a number: ${t}`);
      return `select '${t}' as name, count(*) as now, ${n} as in_copy from ${t} having count(*) <> ${n}`;
    })
    .join("\nunion all ")};`;

const isMain =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const [mode, what = ""] = process.argv.slice(2);
  const read = () => readFileSync(0, "utf8");
  const judged = (r) => {
    for (const line of r.lines) console.log(line);
    process.exitCode = r.ok ? 0 : 1;
  };
  if (mode === "mark" && what in GUIDES)
    console.log(
      markFrom(
        readFileSync(new URL(`../${GUIDES[what]}`, import.meta.url), "utf8"),
        what,
      ),
    );
  else if (mode === "sql") console.log(QUESTIONS);
  else if (mode === "facts" && (what === "none" || what in GUIDES))
    judged(judgeFacts(read(), what));
  else if (mode === "jobs")
    judged(
      judgeJobs(JSON.parse(read()), scheduled(migrations()), documented(doc())),
    );
  else if (mode === "compare" && what)
    console.log(compareSql(JSON.parse(readFileSync(what, "utf8")).tables));
  else {
    console.error(
      "usage: node scripts/rehearse.mjs mark <environment> | sql | facts <environment|none> | jobs | compare <manifest.json>",
    );
    process.exitCode = 2;
  }
}
