#!/usr/bin/env bash
# On-demand performance checks against the local Supabase stack (P1-T04p, P1-T04q). Run before releases.
# Not part of `supabase test db`: wall-clock bounds depend on the machine.
#
#   bash scripts/perf.sh                  every supabase/perf/*.sql
#   bash scripts/perf.sh <file.sql> ...   only these
#
# Each file runs through psql inside the database container, as postgres, in one transaction that
# it rolls back itself: fixtures are inserted, timed and thrown away. The stack must be running
# (`supabase start`); this script never starts, stops or resets it. A file ends with an error when a
# timing is over its bound, and the script then exits 1.
#
# On a shared machine, run it only while holding the shared database lock: a file holds row locks
# (an UPDATE of people) until its rollback, and the ANALYZE of brands, tasks and people writes
# planner statistics that the rollback does not undo (P1-T04p security I-3).
#
# Which database (P1-T04p security I-3): only the local Docker engine. The script refuses to run when
# DOCKER_HOST is set or DOCKER_CONTEXT names a context other than "default", and it always talks to
# the "default" context, so a remote context selected with `docker context use` is never followed.
# The container defaults to supabase_db_<project_id> from supabase/config.jsonc, and it must carry
# that project's Supabase CLI label. PERF_DB_CONTAINER names another container (a private scratch
# copy); it must still be on the local engine.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
project_id="$(sed -n 's/.*"project_id": *"\([^"]*\)".*/\1/p' "$root/supabase/config.jsonc" | head -n 1)"
container="${PERF_DB_CONTAINER:-supabase_db_${project_id}}"

if [ -n "${DOCKER_HOST:-}" ]; then
  echo "perf.sh: refusing to run: DOCKER_HOST is set (only the local Docker engine is allowed)" >&2
  exit 2
fi
if [ -n "${DOCKER_CONTEXT:-}" ] && [ "${DOCKER_CONTEXT}" != "default" ]; then
  echo "perf.sh: refusing to run: DOCKER_CONTEXT is '${DOCKER_CONTEXT}', not the default context" >&2
  exit 2
fi
command -v docker >/dev/null 2>&1 || { echo "perf.sh: docker is not on PATH" >&2; exit 2; }
dk() { docker --context default "$@" </dev/null; }
endpoint="$(dk context inspect default --format '{{.Endpoints.docker.Host}}' 2>/dev/null || true)"
case "$endpoint" in
  unix://*|npipe://*) ;;
  *) echo "perf.sh: refusing to run: the default docker context is not a local engine ('${endpoint:-none}')" >&2; exit 2 ;;
esac
if [ -z "${PERF_DB_CONTAINER:-}" ]; then
  label="$(dk inspect "$container" --format '{{ index .Config.Labels "com.supabase.cli.project" }}' 2>/dev/null || true)"
  if [ "$label" != "$project_id" ]; then
    echo "perf.sh: refusing to run: $container is not the local Supabase database of project $project_id" >&2
    exit 2
  fi
fi

if [ "$#" -gt 0 ]; then files=("$@"); else files=("$root"/supabase/perf/*.sql); fi

status=0
for f in "${files[@]}"; do
  echo "== $(basename "$f") on $container"
  start=$(date +%s)
  if docker --context default exec -i "$container" psql -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 < "$f"; then
    echo "== $(basename "$f"): ok in $(( $(date +%s) - start )) s"
  else
    echo "== $(basename "$f"): FAILED after $(( $(date +%s) - start )) s"
    status=1
  fi
done
exit "$status"
