// node --test scripts/ : every job docs/02 names under "Scheduled jobs" is really scheduled by a migration, and every
// job a migration schedules is named there (P5 loose ends C: tasks.create_recurring() stood in the table for months
// and was scheduled nowhere, so recurring work was never made). Reads files only; what a job does and that scheduling
// it twice changes nothing is pgTAP's (supabase/tests/delivery and beside each module).
import assert from "node:assert/strict";
import test from "node:test";
import { doc, documented, indiaTime, migrations, missing, scheduled, starts, unnamed } from "./scheduled-jobs.mjs";

const jobs = scheduled(migrations());
const rows = documented(doc());
// Hosted Supabase stops a statement after 2 minutes, and pg_cron starts no other job while one of several statements
// says something (20261228081000_52_job_time_limit).
const LIMIT = "set client_min_messages = error; set statement_timeout = '15min'; ";

test("the table and the migrations were read", () => {
  assert.ok(rows.length >= 20, `${rows.length} rows in docs/02`);
  assert.ok(jobs.length >= 25, `${jobs.length} jobs in the migrations`);
  assert.equal(new Set(jobs.map((j) => j.name)).size, jobs.length, "two jobs have the same name");
});

test("every job docs/02 names is scheduled by a migration", () => {
  assert.deepEqual(missing(rows, jobs), []);
});

test("every scheduled job is named in docs/02, and none that the page calls not built", () => {
  assert.deepEqual(unnamed(rows, jobs), []);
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
    [{ name: "kiganto-tasks-recurring", cron: "45 18 * * *", command: `${LIMIT}select tasks.create_recurring()` }],
  );
});

test("a job that works in the database sets its own time limit first", () => {
  // The others only call an edge function; a sync job's command is the name of its function here.
  const inDatabase = jobs.filter((job) => job.command.includes(" ") && !job.command.includes("call_edge_function("));
  assert.ok(inDatabase.length >= 20, `${inDatabase.length} jobs`);
  assert.deepEqual(inDatabase.filter((job) => !job.command.startsWith(`${LIMIT}select `)).map((job) => job.name), []);
});

test("an edit of a function where it stands counts", () => {
  const fn = `create function private.schedule_a() returns void language plpgsql as $$\nperform cron.schedule('kiganto-a', '0 1 * * *', $j$select a('x')$j$);\n$$;\nselect private.schedule_a();`;
  const of = (edit) => scheduled([fn, `${edit}\nselect private.schedule_a();`]).map((job) => `${job.cron} ${job.command}`);
  const call = "perform pg_temp.patch('private.schedule_a()', '$j$select a(''x'')$j$', '$j$select b(''y'')$j$');";
  assert.deepEqual(of(`do $do$ begin ${call} end $do$;`), ["0 1 * * * select b('y')"]);
  assert.deepEqual(of(`do $do$ begin -- ${call}\n end $do$;`), ["0 1 * * * select a('x')"]);
  assert.deepEqual(of(call.replace("schedule_a", "schedule_b")), ["0 1 * * * select a('x')"]);
  // As 20261226211000 writes it: the function named once, then rows of old and new.
  const rows = "v text := pg_get_functiondef('private.schedule_a()'::regprocedure); for o, n in values ('''0 1 * * *'',', '''5 2 * * *'','), ('b', 'c') loop";
  assert.deepEqual(of(rows), ["5 2 * * * select a('x')"]);
  assert.equal(jobs.find((job) => job.name === "kiganto-daily-update-reminder")?.cron, "*/15 * * * *");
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
