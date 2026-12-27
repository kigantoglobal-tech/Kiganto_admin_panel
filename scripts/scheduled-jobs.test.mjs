// node --test scripts/ : every job docs/02 names under "Scheduled jobs" is really scheduled by a migration, and every
// job a migration schedules is named there (P5 loose ends C: tasks.create_recurring() stood in the table for months
// and was scheduled nowhere, so recurring work was never made). Reads files only; what a job does and that scheduling
// it twice changes nothing is pgTAP's (supabase/tests/delivery and beside each module).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../", import.meta.url);
const migrations = () => {
  const dir = new URL("supabase/migrations/", root);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(new URL(f, dir), "utf8"));
};
const doc = () => readFileSync(new URL("docs/02-system-design-flows.md", root), "utf8");

/** SQL without its line comments, so a schedule that stands only in a comment does not count. */
const code = (sql) => sql.replace(/^\s*--.*$/gm, "").replace(/\s--\s.*$/gm, "");

/**
 * [{ name, cron, command }] of what the migrations schedule at the end. A function is what its last definition says, and
 * it counts only when a migration also calls it; edits of a function where it stands (a do block) are not followed.
 * A job scheduled outside any function counts too, and cron.unschedule('name') takes away what stood before it.
 */
export function scheduled(files) {
  const FN = /create (?:or replace )?function private\.(schedule_\w+|sync_registry_\w+)\s*\([\s\S]*?\bas \$\$([\s\S]*?)\$\$;/g;
  const last = new Map();
  const jobs = new Map();
  // The jobs of one body, in the order of the text.
  const run = (body) => {
    for (const m of body.matchAll(/cron\.(?:schedule\('([^']+)',\s*'([^']+)',\s*(?:\$j\$([\s\S]*?)\$j\$|\$\$([\s\S]*?)\$\$|'((?:[^']|'')*)')|unschedule\('([^']+)')/g))
      if (m[6]) jobs.delete(m[6]);
      else jobs.set(m[1], { name: m[1], cron: m[2], command: m[3] ?? m[4] ?? m[5].replaceAll("''", "'") });
  };
  const registries = () => {
    for (const [name, body] of last)
      // (job, edge function, provider, cadence, cron or null, token)
      if (name.startsWith("sync_registry_"))
        for (const m of body.matchAll(/\('([^']+)',\s*'([^']+)',\s*'[^']+',\s*'[^']+',\s*'([^']+)',\s*'[^']+'\)/g))
          jobs.set(`kiganto-${m[1].replaceAll(".", "-")}`, { name: `kiganto-${m[1].replaceAll(".", "-")}`, cron: m[3], command: m[2] });
  };
  // Which function gave which job: a later version of it without the job takes the job away.
  const gave = new Map();
  for (const file of files.map(code)) {
    for (const m of file.matchAll(FN)) last.set(m[1], m[2]);
    const rest = file.replace(FN, (all, name) => `\n--defined ${name}\n`);
    for (const line of rest.matchAll(/--defined (\w+)|(?:select|perform) private\.(schedule_\w+)\(|cron\.(?:un)?schedule\([\s\S]*?\)\s*;/g)) {
      if (line[1] || line[2]) {
        const name = line[1] ?? line[2];
        if (line[1] && !gave.has(name)) continue;
        for (const job of gave.get(name) ?? []) jobs.delete(job);
        const before = new Set(jobs.keys());
        if (name === "schedule_sync_jobs") registries();
        else run(last.get(name) ?? "");
        gave.set(name, [...jobs.keys()].filter((job) => !before.has(job)));
      } else run(line[0]);
    }
  }
  return [...jobs.values()];
}

/** [{ jobs: ["alerts.run('15m')"], when, built }] of the table in docs/02. */
export function documented(markdown) {
  const section = markdown.split(/^## Scheduled jobs$/m)[1] ?? "";
  return section
    .split(/\r?\n/)
    .filter((line) => /^\|\s*`/.test(line))
    .map((line) => {
      const [first, when] = line.split("|").slice(1).map((cell) => cell.trim());
      return { jobs: [...first.matchAll(/`([^`]+)`/g)].map((m) => m[1]), when, built: !when.startsWith("—") };
    });
}

/** Does this job start what the table names: a function, or the edge function of that name? */
const starts = (job, named) =>
  named.includes("(")
    ? job.command.includes(named.replace(/\)$/, ""))
    : job.command === named || job.command.includes(`call_edge_function('${named}')`);

/** "30 18 * * *" (UTC) as India time, for a job that runs once a day or once a week; else null. */
export function indiaTime(cron) {
  const m = /^(\d+) (\d+) \* \* (?:\*|\d)$/.exec(cron);
  if (!m) return null;
  const minutes = (Number(m[2]) * 60 + Number(m[1]) + 330) % 1440;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

const jobs = scheduled(migrations());
const rows = documented(doc());

test("the table and the migrations were read", () => {
  assert.ok(rows.length >= 20, `${rows.length} rows in docs/02`);
  assert.ok(jobs.length >= 25, `${jobs.length} jobs in the migrations`);
  assert.equal(new Set(jobs.map((j) => j.name)).size, jobs.length, "two jobs have the same name");
});

test("every job docs/02 names is scheduled by a migration", () => {
  const missing = rows
    .filter((row) => row.built)
    .flatMap((row) => row.jobs)
    // Named beside the job that calls it, not started by the clock itself.
    .filter((named) => named !== "daily-client-report")
    .filter((named) => !jobs.some((job) => starts(job, named)));
  assert.deepEqual(missing, []);
});

test("every scheduled job is named in docs/02, and none that the page calls not built", () => {
  const built = rows.filter((row) => row.built).flatMap((row) => row.jobs);
  assert.deepEqual(
    jobs.filter((job) => !built.some((named) => starts(job, named))).map((job) => job.name),
    [],
  );
});

test("a job that runs once a day runs at the time the page gives", () => {
  for (const row of rows.filter((r) => r.built && r.jobs.length === 1 && /^(?:Monday )?\d\d:\d\d(?: every night)?$/.test(r.when))) {
    const time = row.when.match(/\d\d:\d\d/)[0];
    const found = jobs.filter((job) => starts(job, row.jobs[0])).map((job) => indiaTime(job.cron));
    if (found.length === 1 && found[0] !== null) assert.equal(found[0], time, row.jobs[0]);
  }
  assert.equal(indiaTime("45 18 * * *"), "00:15");
  assert.equal(indiaTime("30 0 * * 1"), "06:00");
});

test("recurring work has its job, under the name the runbook uses", () => {
  assert.deepEqual(
    jobs.filter((job) => job.command.includes("tasks.create_recurring")),
    [{ name: "kiganto-tasks-recurring", cron: "45 18 * * *", command: "select tasks.create_recurring()" }],
  );
});

test("a schedule in a comment, in a replaced function or in one that nobody calls does not count", () => {
  const fn = (name, body) => `create or replace function private.${name}() returns void language plpgsql as $$\n${body}\n$$;`;
  const one = "perform cron.schedule('kiganto-a', '0 1 * * *', $j$select a()$j$);";
  assert.equal(scheduled([`-- ${one}`]).length, 0);
  assert.equal(scheduled([fn("schedule_a", one)]).length, 0);
  assert.equal(scheduled([fn("schedule_a", one), "select private.schedule_a();"]).length, 1);
  assert.equal(scheduled([fn("schedule_a", one), "select private.schedule_a();", fn("schedule_a", "null;")]).length, 0);
});

test("a job scheduled outside a function counts, and one that is unscheduled later does not", () => {
  const direct = "select cron.schedule('kiganto-b', '5 1 * * *', 'select b(''x'')');";
  assert.deepEqual(scheduled([direct]), [{ name: "kiganto-b", cron: "5 1 * * *", command: "select b('x')" }]);
  assert.equal(scheduled([direct, "select cron.unschedule('kiganto-b');"]).length, 0);
  assert.equal(scheduled(["select cron.unschedule('kiganto-b');", direct]).length, 1);
  const fn = `create function private.schedule_a() returns void language plpgsql as $$\nperform cron.schedule('kiganto-a', '0 1 * * *', $j$select a()$j$);\n$$;\nselect private.schedule_a();`;
  assert.equal(scheduled([fn, "do $do$ begin perform cron.unschedule('kiganto-a'); end $do$;"]).length, 0);
  // The one of 14_cron, which clears a database that is not staging or production, names no job.
  assert.equal(scheduled([fn, "do $do$ begin perform cron.unschedule(j.jobid) from cron.job j where j.jobname like 'kiganto-%'; end $do$;"]).length, 1);
});
