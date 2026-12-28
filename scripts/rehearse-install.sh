#!/usr/bin/env bash
# The first deploy and a restore, rehearsed on the local stack that is already running (CI: after the pgTAP run).
#
#   bash scripts/rehearse-install.sh [staging] [restore] [production]      no name: all three, in this order
#
#   staging      the mark as docs/11 step 5 writes it, every migration, the data as deploy-staging.yml loads it (twice),
#                what the deploy asks the database, every background job there and run once
#   restore      Way B of docs/runbook.md with the database the step before left: copied as backup.yml does it, checked,
#                loaded into an empty database without a mark, compared table by table. Needs "staging" before it
#   production   as staging, with docs/12 part 2 and the load of deploy-prod.yml; and nothing made up may get in
#
# It EMPTIES the local database, several times. Outside CI it runs only with REHEARSE_LOCAL=yes; afterwards run
# `supabase db reset`. It talks to the local container only, starts and stops nothing, and reads no .env file.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
container=supabase_db_kiganto-os # "supabase_db_" and project_id of supabase/config.jsonc

if [ "${CI:-}" != true ] && [ "${REHEARSE_LOCAL:-}" != yes ]; then
  echo "This empties the local database. If that is fine: REHEARSE_LOCAL=yes bash scripts/rehearse-install.sh" >&2
  exit 2
fi
[ $# -gt 0 ] || set -- staging restore production
for part in "$@"; do
  case "$part" in staging | restore | production) ;; *) echo "unknown part: $part" >&2; exit 2 ;; esac
done

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
# A copy of supabase/, so the mark can stand before the first migration. No .env file and no link to a project.
tar -C "$root" --exclude='.env*' --exclude='.temp' --exclude='.branches' -cf - supabase | tar -C "$work" -xf -
mark_file="$work/supabase/migrations/20200101000000_mark_written_by_hand.sql"

db() { docker exec -i "$container" psql -U postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
judge() { node "$root/scripts/rehearse.mjs" "$@"; }
stop() {
  echo "FAIL $1"
  if [ -s "$work/log" ]; then grep -iE 'error|detail|context|hint' "$work/log" | cut -c1-400 | head -8 || true; tail -n 5 "$work/log" | cut -c1-400; fi
  exit 1
}
# Every migration on an empty database. $1: staging, production, or none for no mark.
install() {
  rm -f "$mark_file"
  if [ "$1" != none ]; then judge mark "$1" > "$mark_file"; fi
  (cd "$work" && supabase db reset --no-seed) < /dev/null > "$work/log" 2>&1 || stop "the migrations do not install (mark: $1)"
  echo "ok   every migration is installed (mark: $1)"
}
load() { # $1: what it is, then psql's flags; the SQL comes on stdin
  local what="$1"
  shift
  db "$@" > "$work/log" 2>&1 || stop "$what does not load"
  echo "ok   $what loads"
}
ask_as_the_deploy() { # $1: staging, production or none
  judge sql | db -At > "$work/facts" 2> "$work/log" || stop "a query of the deploy fails"
  judge facts "$1" < "$work/facts"
}
run_every_job() {
  db -At > "$work/jobs.json" 2> "$work/log" << 'SQL' || stop "the background jobs could not be run"
create temporary table ran (name text, result text, ms int);
do $$
declare j record; v_from timestamptz; v_result text;
begin
  for j in select jobname, command from cron.job order by jobname loop
    v_from := clock_timestamp();
    begin
      -- A command keeps its warnings to the log; here they are read, below.
      execute replace(j.command, 'set client_min_messages = error; ', '');
      v_result := 'ok';
    exception when others then v_result := sqlstate || ' ' || left(sqlerrm, 300);
    end;
    insert into ran values (j.jobname, v_result, extract(epoch from clock_timestamp() - v_from) * 1000);
  end loop;
end $$;
select json_build_object(
  'jobs', (select json_agg(json_build_object('name', jobname, 'active', active)) from cron.job),
  'ran', (select json_agg(ran) from ran),
  'kpi', (select json_agg(failures) from kpi.runs where failures <> '[]'::jsonb));
SQL
  # What the jobs said on the way: a KPI that fails does not stop its job, it warns.
  node -e 'const { readFileSync } = require("node:fs"); const [jobs, log] = process.argv.slice(1).map((f) => readFileSync(f, "utf8")); console.log(JSON.stringify({ ...JSON.parse(jobs), warnings: log }))' "$work/jobs.json" "$work/log" | judge jobs
  { grep -E '^WARNING' "$work/log" | sort | uniq -c | cut -c1-300; } || true
}

staging() {
  install staging
  cat "$root/supabase/seed/reference.sql" "$root/supabase/seed.sql" | load "the reference data and the made-up people"
  load "the reference data, a second time" < "$root/supabase/seed/reference.sql"
  ask_as_the_deploy staging
  run_every_job
}

production() {
  local n
  install production
  for n in first second; do
    cat "$root/scripts/prod/reference-before.sql" "$root/supabase/seed/reference.sql" "$root/scripts/prod/reference-after.sql" |
      load "the reference data, $n time" --single-transaction
  done
  if db < "$root/supabase/seed.sql" > "$work/log" 2>&1; then stop "production accepts supabase/seed.sql"; fi
  grep -q 'must never run in production' "$work/log" || stop "supabase/seed.sql was refused, but not by its guard"
  echo "ok   supabase/seed.sql is refused by its guard"
  ask_as_the_deploy production
  [ "$(db -At -c "select auth_hooks.test_sign_in_enabled() or exists (select 1 from public.people where work_email like '%.test')")" = f ] ||
    { : > "$work/log"; stop "production has the test sign-in or a made-up person"; }
  echo "ok   no test sign-in and no made-up person"
  run_every_job
}

restore() {
  local dump="$work/dump" last before
  if [ "$(db -At -c "select count(*) > 0 from public.people")" != t ]; then stop "there is nothing to copy: run staging before restore"; fi
  mkdir "$dump"
  # The three dumps of .github/workflows/backup.yml, from the local database.
  (cd "$work" &&
    supabase db dump --local --role-only --file dump/roles.sql &&
    supabase db dump --local --file dump/schema.sql &&
    supabase db dump --local --data-only --use-copy --schema "$(node "$root/scripts/backup-check.mjs" schemas)" --file dump/data.sql) \
    < /dev/null > "$work/log" 2>&1 || stop "the database cannot be copied"
  last="$(db -At -c "select max(version) from supabase_migrations.schema_migrations")"
  BACKUP_TARGET=staging BACKUP_COMMIT=rehearsal BACKUP_LAST_MIGRATION="$last" node "$root/scripts/backup-check.mjs" check "$dump"
  install none
  { echo "set session_replication_role = replica;"; cat "$root/scripts/prod/restore-empty.sql" "$dump/data.sql"; } |
    load "the copy" --single-transaction
  judge compare "$dump/manifest.json" | db -At > "$work/log" 2>&1 || stop "the copy cannot be compared"
  [ ! -s "$work/log" ] || stop "tables whose number of rows differs (name, now, in the copy)"
  echo "ok   every table has as many rows as the copy"
  ask_as_the_deploy none
  [ "$(db -At -c "select count(*) from cron.job")" = 0 ] || stop "a background job runs in the restored copy"
  echo "ok   no background job runs in the restored copy"
  # It works on: triggers are on again, and the log counts on from its last number.
  before="$(db -At -c "select max(id) from public.audit_log")"
  db -c "insert into public.holidays (day, name) values (current_date + 400, 'Rehearsal')" > "$work/log" 2>&1 || stop "the restored database takes no new row"
  [ "$(db -At -c "select max(id) > $before from public.audit_log")" = t ] || stop "the restored database writes no log"
  echo "ok   a new row is written and the log goes on"
}

for part in "$@"; do
  echo "== $part"
  from=$SECONDS
  "$part"
  echo "== $part: $((SECONDS - from)) seconds"
done
