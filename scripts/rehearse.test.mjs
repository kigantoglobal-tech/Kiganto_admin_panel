// node --test scripts/ : the judging half of rehearse-install.sh on made-up answers, and the rules of the script itself
// (no database, no network, nothing is run but bash's own reading of the script).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  QUESTIONS,
  compareSql,
  judgeFacts,
  judgeJobs,
  markFrom,
} from "./rehearse.mjs";
import { doc, documented, migrations, scheduled } from "./scheduled-jobs.mjs";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const script = read("scripts/rehearse-install.sh");
const code = script.replace(/^\s*#.*$/gm, "");
const guides = {
  staging: read("docs/11-staging-setup.md"),
  production: read("docs/12-production-setup.md"),
};
const bad = (r) => r.lines.filter((l) => l.startsWith("FAIL")).join("\n");

test("the guides hold the SQL of the mark once, each its own word, and as the migration makes the table", () => {
  const squeeze = (s) => s.replace(/\s+/g, " ");
  const migration = squeeze(
    read("supabase/migrations/20261227020000_42_environment_mark.sql").replace(
      /^--.*$/gm,
      "",
    ),
  );
  for (const [name, guide] of Object.entries(guides)) {
    const sql = markFrom(guide, name);
    const [schema, table, insert] = squeeze(sql)
      .trim()
      .split(/(?<=;) /);
    assert.ok(migration.includes(schema), `${name}: ${schema}`);
    assert.ok(migration.includes(table), `${name}: ${table}`);
    assert.equal(
      insert,
      `insert into kiganto_environment.mark (name) values ('${name}');`,
    );
  }
  assert.throws(() => markFrom(guides.staging, "production"));
  assert.throws(() => markFrom("no block here", "staging"));
});

const facts = (over = {}) =>
  JSON.stringify({
    app_environment: "staging",
    owner_reads_auth: true,
    hooks_callable: true,
    reference_loaded: true,
    test_domain_allowed: true,
    ...over,
  });
const VAULT = '{"vault_cron_secret_long" : null}';

test("the answers of the deploy's queries: right for staging, production and a database without a mark", () => {
  assert.equal(
    bad(judgeFacts(`staging\n${facts()}\n${VAULT}\n\n`, "staging")),
    "",
  );
  const production = {
    app_environment: "production",
    test_domain_allowed: false,
  };
  assert.equal(
    bad(
      judgeFacts(
        `production\n${facts(production)}\n${VAULT}\n\n`,
        "production",
      ),
    ),
    "",
  );
  assert.equal(
    bad(
      judgeFacts(`\n${facts({ app_environment: "" })}\n${VAULT}\n\n`, "none"),
    ),
    "",
  );
});

test("a wrong mark, made-up data in production, an unreadable Vault or a preflight without an answer fail", () => {
  for (const [output, environment, words] of [
    [`\n${facts()}\n${VAULT}\n\n`, "staging", /reads the mark as ""/],
    [
      `staging\n${facts({ app_environment: "" })}\n${VAULT}\n\n`,
      "staging",
      /the mark/,
    ],
    [
      `production\n${facts({ app_environment: "production" })}\n${VAULT}\n\n`,
      "production",
      /made-up sign-in domain is allowed/,
    ],
    [`staging\n${facts()}\n{}\n\n`, "staging", /Vault/],
    [`staging\n${facts()}\n${VAULT}\n`, "staging", /without the table/],
    [
      `staging\n${facts({ hooks_callable: false })}\n${VAULT}\n\n`,
      "staging",
      /sign-in hooks/,
    ],
  ]) {
    const r = judgeFacts(output, environment);
    assert.equal(r.ok, false);
    assert.match(bad(r), words);
  }
  assert.match(QUESTIONS, /^begin;[\s\S]*rollback;$/);
});

const rows = documented(doc());
const expected = scheduled(migrations());
const good = () => ({
  jobs: expected.map((j) => ({ name: j.name, active: true })),
  ran: expected.map((j) => ({ name: j.name, result: "ok", ms: 5 })),
  kpi: null,
  warnings: "WARNING:  delivery: 2 sends are due\n",
});
const judge = (change) => {
  const answer = good();
  change(answer);
  return judgeJobs(answer, expected, rows);
};

test("every job there, on and without an error passes", () => {
  const r = judge(() => {});
  assert.equal(r.ok, true, bad(r));
  assert.match(
    r.lines[0],
    new RegExp(`^ok {3}${expected.length} background jobs`),
  );
});

test("a job that is missing, off, unknown, not run or in error fails, and so does a KPI", () => {
  const name = "kiganto-tasks-recurring";
  const without = (list) => list.filter((j) => j.name !== name);
  for (const [change, words] of [
    [
      (a) => ((a.jobs = without(a.jobs)), (a.ran = without(a.ran))),
      /kiganto-tasks-recurring is missing[\s\S]*tasks\.create_recurring\(\), which docs\/02 names/,
    ],
    [(a) => ((a.jobs = null), (a.ran = null)), /is missing/],
    [(a) => (a.jobs[0].active = false), /is off/],
    [
      (a) => a.jobs.push({ name: "kiganto-x", active: true }),
      /kiganto-x is scheduled by no migration/,
    ],
    [(a) => (a.ran = without(a.ran)), /was not run/],
    [
      (a) => (a.ran[1].result = "42501 permission denied"),
      /42501 permission denied/,
    ],
    [(a) => (a.kpi = [[{ code: "AM-01" }]]), /AM-01/],
    [
      (a) =>
        (a.warnings =
          "WARNING:  kpi.compute_all: AM-02 failed for the period\n"),
      /AM-02/,
    ],
  ]) {
    const r = judge(change);
    assert.equal(r.ok, false);
    assert.match(bad(r), words);
  }
});

test("the comparison names a table only when the numbers differ, and takes nothing but tables and numbers", () => {
  assert.equal(
    compareSql({ "public.people": 3, "kpi.runs": 0 }),
    "select 'public.people' as name, count(*) as now, 3 as in_copy from public.people having count(*) <> 3\n" +
      "union all select 'kpi.runs' as name, count(*) as now, 0 as in_copy from kpi.runs having count(*) <> 0;",
  );
  assert.throws(() => compareSql({ "public.people; drop": 1 }));
  assert.throws(() => compareSql({ "public.people": "1" }));
});

test("the script asks before it empties a database, stays local and leaves the stack alone", () => {
  assert.ok(
    code.indexOf("REHEARSE_LOCAL") < code.indexOf("supabase db reset"),
    "the guard comes first",
  );
  assert.doesNotMatch(
    code,
    /docker (start|stop|rm|restart|compose)|supabase (start|stop|link|login)|--remote|--linked|db push|dblock|set -x/,
  );
  assert.match(code, /--exclude='\.env\*'/);
  assert.match(
    read("supabase/config.jsonc"),
    new RegExp(`"project_id": "${/supabase_db_([a-z-]+)/.exec(code)[1]}"`),
  );
});

test("the rehearsed copy and loads are those of the workflows", () => {
  const backup = read(".github/workflows/backup.yml");
  const flags = (text, from) =>
    [...text.matchAll(from)].map((m) =>
      m[1]
        .replace(/--file \S+/, "")
        .replaceAll("$root/", "")
        .replaceAll('"', "")
        .replace(/\s+/g, " ")
        .trim(),
    );
  const copied = flags(code, /supabase db dump --local(.*?)(?: &&|\) \\)$/gm);
  assert.equal(copied.length, 3);
  assert.deepEqual(
    copied,
    flags(backup, /supabase db dump --remote="\$url"(.*)$/gm),
  );
  const names = (text) =>
    [
      ...text.matchAll(
        /(scripts\/prod\/reference-before\.sql|supabase\/seed\/reference\.sql|scripts\/prod\/reference-after\.sql)/g,
      ),
    ].map((m) => m[1]);
  assert.deepEqual(
    names(code.slice(code.indexOf("production() {"))),
    names(
      read(".github/workflows/deploy-prod.yml")
        .replace(/^\s*#.*$/gm, "")
        .split("Load the reference data")[1],
    ),
  );
});

test("CI runs it after the pgTAP run, in the part with the database tests", () => {
  const ci = read(".github/workflows/ci.yml");
  const step = ci.indexOf("bash scripts/rehearse-install.sh");
  assert.ok(step > ci.indexOf("supabase test db\n"), "after the pgTAP run");
  assert.match(
    ci.slice(ci.lastIndexOf("- name:", step), step),
    /if: matrix\.part == 'database tests'/,
  );
});

test(
  "bash can read the script",
  { skip: process.platform === "win32" && "bash -n by hand on Windows" },
  () => {
    execFileSync("bash", [
      "-n",
      fileURLToPath(new URL("./rehearse-install.sh", import.meta.url)),
    ]);
  },
);
